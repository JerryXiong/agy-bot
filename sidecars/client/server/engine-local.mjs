import { execFile } from 'node:child_process';
import fs from 'node:fs';
import { promisify } from 'node:util';
import {
  canonicalizeToolCallKey,
  executeLocalTool,
  formatLocalToolSummary,
  getLocalToolDefinitions,
} from './local-tools.mjs';

const execFileAsync = promisify(execFile);

const MAX_TOOL_CAPABILITY_CACHE = 128;
const modelsWithoutTools = new Set();

export function clearLocalToolCapabilityCache() {
  modelsWithoutTools.clear();
}

export function getModelsWithoutTools() {
  return Array.from(modelsWithoutTools);
}

function markModelWithoutTools(cacheKey) {
  if (!cacheKey) return;
  if (modelsWithoutTools.size >= MAX_TOOL_CAPABILITY_CACHE) {
    const oldest = modelsWithoutTools.values().next().value;
    if (oldest !== undefined) modelsWithoutTools.delete(oldest);
  }
  modelsWithoutTools.add(cacheKey);
}

/**
 * Lightweight streaming repetition detector for reasoning / content loops.
 * Catches both consecutive periodic suffix loops and alternating multi-paragraph loops.
 */
export function detectStreamingRepetition(rawText, { isThinking = false } = {}) {
  const text = String(rawText || '');
  if (text.length < 480) {
    return { detected: false, kind: null };
  }

  // Rule A: Consecutive periodic suffix repetition
  const tail = text.slice(-2400);
  const maxPeriod = Math.min(400, Math.floor(tail.length / 5));
  for (let period = 16; period <= maxPeriod; period += 1) {
    const unit = tail.slice(-period);
    if (unit.replace(/[\s\-=_*#`~.]/g, '').length < 6) {
      continue;
    }
    let count = 1;
    let cursor = tail.length - period;
    while (cursor - period >= 0 && tail.slice(cursor - period, cursor) === unit) {
      count += 1;
      cursor -= period;
    }
    if (count >= 5 && period * count >= 240) {
      return {
        detected: true,
        kind: 'consecutive',
        sample: unit.trim().slice(0, 120),
      };
    }
  }

  // Rule B: Multi-paragraph or alternating sentence block repetition
  if (text.length >= 900) {
    const win = text.slice(-4800);
    let blocks = win.split(/\n+/).map((b) => b.replace(/\s+/g, ' ').trim()).filter(Boolean);
    if (blocks.length < 6) {
      blocks = win.split(/(?<=[。！？.!?])\s*/).map((b) => b.replace(/\s+/g, ' ').trim()).filter(Boolean);
    }

    const counts = new Map();
    for (const block of blocks) {
      if (block.length < 35) continue;
      counts.set(block, (counts.get(block) || 0) + 1);
    }

    const minCount = isThinking ? 4 : 5;
    const minRepeatedChars = isThinking ? 600 : 900;
    let maxCount = 0;
    let repeatedChars = 0;
    let sample = '';
    for (const [block, count] of counts.entries()) {
      if (count > maxCount) {
        maxCount = count;
        sample = block.slice(0, 120);
      }
      if (count >= 3) {
        repeatedChars += (count - 1) * block.length;
      }
    }
    if (maxCount >= minCount && repeatedChars >= minRepeatedChars) {
      return {
        detected: true,
        kind: 'block',
        sample,
      };
    }
  }

  return { detected: false, kind: null };
}

export const LOCAL_LLM_PRESETS = {
  omlx: { id: 'omlx', label: 'oMLX', defaultUrl: 'http://127.0.0.1:8000' },
  lmstudio: { id: 'lmstudio', label: 'LM Studio', defaultUrl: 'http://127.0.0.1:1234' },
  ollama: { id: 'ollama', label: 'Ollama', defaultUrl: 'http://127.0.0.1:11434' },
  deepseek: { id: 'deepseek', label: 'DeepSeek', defaultUrl: 'https://api.deepseek.com' },
  openrouter: { id: 'openrouter', label: 'OpenRouter', defaultUrl: 'https://openrouter.ai/api' },
  openai: { id: 'openai', label: 'OpenAI', defaultUrl: 'https://api.openai.com' },
  custom: { id: 'custom', label: 'Custom OpenAI API', defaultUrl: 'http://127.0.0.1:8000' },
};

export function parseQualifiedModelId(rawModel) {
  const raw = String(rawModel || '').trim();
  const sep = raw.indexOf('::');
  if (sep > 0) {
    return {
      providerId: raw.slice(0, sep).trim(),
      modelId: raw.slice(sep + 2).trim(),
    };
  }
  return { providerId: null, modelId: raw };
}

export function formatQualifiedModelId(providerId, modelId) {
  const cleanModel = String(modelId || '').trim();
  const cleanProv = String(providerId || '').trim();
  if (!cleanModel) return '';
  if (!cleanProv || cleanProv === 'default') return cleanModel;
  return `${cleanProv}::${cleanModel}`;
}

export function normalizeManualModels(raw) {
  const items = Array.isArray(raw)
    ? raw
    : typeof raw === 'string'
      ? raw.split(/[\n,]+/)
      : [];
  const seen = new Set();
  const out = [];
  for (const entry of items) {
    const clean = String(entry || '').trim();
    if (!clean || seen.has(clean)) continue;
    seen.add(clean);
    out.push(clean);
    if (out.length >= 64) break;
  }
  return out;
}

export function normalizeModelProvider(raw, fallbackIndex = 0) {
  const presetRaw = String(raw?.preset || 'custom').trim().toLowerCase();
  const preset = Object.prototype.hasOwnProperty.call(LOCAL_LLM_PRESETS, presetRaw)
    ? presetRaw
    : 'custom';
  const presetMeta = LOCAL_LLM_PRESETS[preset];
  const rawId = String(raw?.id || '').trim().replace(/[^a-zA-Z0-9_-]/g, '_');
  const id = rawId || (fallbackIndex === 0 ? 'default' : `prov_${fallbackIndex}`);
  const rawName = String(raw?.name || '').trim().slice(0, 64);
  const name = rawName || presetMeta.label;
  const baseUrl = normalizeLocalBaseUrl(raw?.baseUrl || presetMeta.defaultUrl);
  const apiKey = typeof raw?.apiKey === 'string' ? raw.apiKey.trim() : '';
  const enabled = raw?.enabled !== false;
  const manualModels = normalizeManualModels(raw?.manualModels);
  return { id, name, preset, baseUrl, apiKey, enabled, manualModels };
}

export function resolveProviderForBot(botModel, providers = []) {
  const list = Array.isArray(providers) && providers.length > 0
    ? providers
    : [normalizeModelProvider({ id: 'default', ...resolveLocalConfig() }, 0)];
  const parsed = parseQualifiedModelId(botModel);
  let matched = null;
  if (parsed.providerId) {
    matched = list.find((p) => p.id === parsed.providerId) || null;
  }
  if (!matched) {
    matched = list.find((p) => p.id === 'default' && p.enabled !== false)
      || list.find((p) => p.enabled !== false)
      || list[0];
  }
  return {
    provider: matched,
    config: resolveLocalConfig(matched),
    modelId: parsed.modelId,
  };
}

const CLOUD_MODEL_ALIASES = new Set([
  'pro',
  'flash',
  'flash_lite',
  'flash-lite',
  'gemini 4 pro',
  'gemini 4 flash',
  'gemini 4 flash lite',
]);

const NON_CHAT_MODEL_TYPES = new Set([
  'embedding',
  'reranker',
  'audio_tts',
  'audio_asr',
  'tts',
  'asr',
  'markitdown',
  'decision',
]);

function makeAbortError(message = 'Local LLM turn cancelled') {
  const err = new Error(message);
  err.name = 'AbortError';
  return err;
}

function makeTimeoutError(timeoutMs) {
  const err = new Error(`Local LLM request timed out after ${timeoutMs}ms`);
  err.name = 'TimeoutError';
  return err;
}

export function normalizeLocalBaseUrl(rawUrl) {
  const clean = String(rawUrl || '').trim();
  const base = clean || 'http://127.0.0.1:8000';
  return base.replace(/\/+$/, '').replace(/\/v1$/i, '');
}

export function resolveLocalConfig(override = null) {
  const envUrl = process.env.LOCAL_LLM_URL || 'http://127.0.0.1:8000';
  const envKey = process.env.LOCAL_LLM_API_KEY || '';
  const presetRaw = String(override?.preset || '').trim().toLowerCase();
  const preset = Object.prototype.hasOwnProperty.call(LOCAL_LLM_PRESETS, presetRaw)
    ? presetRaw
    : 'omlx';
  const baseUrl = normalizeLocalBaseUrl(override?.baseUrl || envUrl);
  const apiKey =
    override && typeof override.apiKey === 'string'
      ? override.apiKey.trim()
      : String(envKey).trim();
  return { preset, baseUrl, apiKey };
}

export function getOmlxBaseUrl(override = null) {
  return resolveLocalConfig(override).baseUrl;
}

function buildLocalHeaders(config, extra = {}) {
  const apiKey = String(config?.apiKey || '').trim();
  return {
    ...(apiKey ? { Authorization: `Bearer ${apiKey}` } : {}),
    ...extra,
  };
}

function isChatModelEntry(item) {
  if (!item || typeof item.id !== 'string' || !item.id.trim()) return false;
  const modelType = String(item.model_type || '').trim().toLowerCase();
  return !NON_CHAT_MODEL_TYPES.has(modelType);
}

export async function listLocalModels({ timeoutMs = 2500, signal, config = null } = {}) {
  const resolved = resolveLocalConfig(config);
  const baseUrl = resolved.baseUrl;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  timer.unref?.();

  const onExternalAbort = () => controller.abort(signal?.reason);
  if (signal) {
    if (signal.aborted) {
      clearTimeout(timer);
      return { ok: false, baseUrl, preset: resolved.preset, models: [] };
    }
    signal.addEventListener('abort', onExternalAbort, { once: true });
  }

  try {
    const res = await fetch(`${baseUrl}/v1/models`, {
      headers: buildLocalHeaders(resolved),
      signal: controller.signal,
    });
    if (!res.ok) {
      return { ok: false, baseUrl, preset: resolved.preset, models: [], error: `HTTP ${res.status}` };
    }
    const json = await res.json();
    const rawList = Array.isArray(json?.data) ? json.data : [];
    const models = rawList
      .filter(isChatModelEntry)
      .map((m) => ({
        id: m.id.trim(),
        modelType: m.model_type || 'chat',
        maxModelLen: typeof m.max_model_len === 'number' ? m.max_model_len : null,
      }));
    return { ok: true, baseUrl, preset: resolved.preset, models };
  } catch (err) {
    const errMsg =
      err?.name === 'AbortError'
        ? `Timed out after ${timeoutMs}ms`
        : err?.cause?.code || err?.message || 'Connection failed';
    return { ok: false, baseUrl, preset: resolved.preset, models: [], error: String(errMsg) };
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', onExternalAbort);
  }
}

export const listOmlxModels = listLocalModels;

export async function listProviderModels(provider, { timeoutMs = 4500, signal } = {}) {
  const norm = normalizeModelProvider(provider);
  if (!norm.enabled) {
    return {
      providerId: norm.id,
      providerName: norm.name,
      preset: norm.preset,
      baseUrl: norm.baseUrl,
      enabled: false,
      ok: false,
      models: [],
      error: null,
    };
  }
  const probe = await listLocalModels({ config: norm, timeoutMs, signal });
  const merged = [];
  const seenRawIds = new Set();

  for (const m of probe.models || []) {
    if (!m?.id || seenRawIds.has(m.id)) continue;
    seenRawIds.add(m.id);
    merged.push({
      id: formatQualifiedModelId(norm.id, m.id),
      modelId: m.id,
      label: m.id,
      providerId: norm.id,
      providerName: norm.name,
      modelType: m.modelType || 'chat',
      maxModelLen: m.maxModelLen ?? null,
    });
  }

  for (const manualId of norm.manualModels || []) {
    if (seenRawIds.has(manualId)) continue;
    seenRawIds.add(manualId);
    merged.push({
      id: formatQualifiedModelId(norm.id, manualId),
      modelId: manualId,
      label: manualId,
      providerId: norm.id,
      providerName: norm.name,
      modelType: 'chat',
      maxModelLen: null,
    });
  }

  const effectiveOk = Boolean(probe.ok) || merged.length > 0;
  return {
    providerId: norm.id,
    providerName: norm.name,
    preset: norm.preset,
    baseUrl: norm.baseUrl,
    enabled: true,
    ok: effectiveOk,
    models: merged,
    error: probe.ok ? null : (probe.error || null),
  };
}

export async function listAllProvidersModels(providers = [], { timeoutMs = 4500, signal } = {}) {
  const list = Array.isArray(providers) && providers.length > 0
    ? providers.map((p, idx) => normalizeModelProvider(p, idx))
    : [normalizeModelProvider({ id: 'default', ...resolveLocalConfig() }, 0)];

  const results = await Promise.all(
    list.map((prov) => listProviderModels(prov, { timeoutMs, signal }))
  );

  const flatModels = [];
  for (const r of results) {
    if (r.enabled && Array.isArray(r.models)) {
      flatModels.push(...r.models);
    }
  }
  const primary = results.find((r) => r.providerId === 'default') || results[0];
  const anyOk = results.some((r) => r.enabled && r.ok);
  return {
    ok: anyOk,
    baseUrl: primary?.baseUrl || 'http://127.0.0.1:8000',
    preset: primary?.preset || 'omlx',
    models: flatModels,
    providers: results,
    error: anyOk ? null : (primary?.error || null),
  };
}

async function resolveLocalModel(botModel, config, signal) {
  const raw = String(botModel || '').trim();
  const isCloudId =
    !raw ||
    CLOUD_MODEL_ALIASES.has(raw.toLowerCase()) ||
    /^(gemini-|claude-)/i.test(raw);
  if (!isCloudId) {
    return raw;
  }
  const envModel = process.env.LOCAL_LLM_MODEL || process.env.OMLX_MODEL;
  if (envModel) {
    return envModel.trim();
  }
  const listing = await listLocalModels({ config, signal });
  if (listing.models.length > 0) {
    return listing.models[0].id;
  }
  return 'default';
}

function splitInlineThinkTags(rawText, separateReasoning) {
  const thinkBlocks = [];
  let text = String(rawText || '');

  text = text.replace(/<think>([\s\S]*?)<\/think>/gi, (_, inner) => {
    const clean = String(inner || '').trim();
    if (clean) thinkBlocks.push(clean);
    return '';
  });

  const openIdx = text.search(/<think>/i);
  if (openIdx !== -1) {
    const inside = text.slice(openIdx + 7).trim();
    if (inside) thinkBlocks.push(inside);
    text = text.slice(0, openIdx);
  }

  const combinedThinking = [String(separateReasoning || '').trim(), ...thinkBlocks]
    .filter(Boolean)
    .join('\n\n')
    .trim();

  return {
    displayThinking: combinedThinking,
    displayText: text.trim(),
  };
}

function normalizeHistory(history) {
  if (!Array.isArray(history)) return [];
  const out = [];
  for (const item of history) {
    if (!item) continue;
    const text = String(item.content ?? item.text ?? '').trim();
    if (!text) continue;
    if (item.type === 'routing_trace') continue;
    const role = item.role === 'user' ? 'user' : 'assistant';
    out.push({ role, content: text });
  }
  return out;
}

function resolveWebSearchScript() {
  const p = String(process.env.AGY_BOT_WEB_SEARCH_SCRIPT || '').trim();
  if (p && fs.existsSync(p)) {
    return p;
  }
  return null;
}

export function isLocalWebSearchAvailable() {
  return Boolean(resolveWebSearchScript());
}

async function runPythonWebScript(args, signal, execTimeoutMs = 20000) {
  const scriptPath = resolveWebSearchScript();
  if (!scriptPath) {
    throw new Error('Local web-search helper script not installed');
  }
  const pythonBin = process.env.AGY_BOT_PYTHON_BIN || 'python3';
  const { stdout, stderr } = await execFileAsync(pythonBin, [scriptPath, ...args], {
    timeout: execTimeoutMs,
    maxBuffer: 4 * 1024 * 1024,
    signal,
    env: process.env,
  });
  return String(stdout || stderr || '').trim();
}

async function streamOneLocalRound({
  config,
  model,
  messages,
  tools,
  signal,
  onActivity,
  onChunkProgress,
}) {
  const baseUrl = config.baseUrl;
  const body = {
    model,
    messages,
    stream: true,
    stream_options: { include_usage: true },
    temperature: 0.7,
    ...(Array.isArray(tools) && tools.length > 0 ? { tools, tool_choice: 'auto' } : {}),
  };

  const roundController = new AbortController();
  const onParentAbort = () => roundController.abort(signal?.reason);
  if (signal) {
    if (signal.aborted) {
      throw signal.reason || makeAbortError();
    }
    signal.addEventListener('abort', onParentAbort, { once: true });
  }

  let toolsUnsupported = false;
  let repetitionAborted = false;
  let finishReason = null;
  let partialText = '';
  let partialThinking = '';
  let actualModel = model;
  let roundUsage = null;
  const toolCallMap = new Map();
  let reader = null;

  try {
    let res = null;
    for (let attempt = 0; attempt <= 2; attempt += 1) {
      res = await fetch(`${baseUrl}/v1/chat/completions`, {
        method: 'POST',
        headers: buildLocalHeaders(config, {
          'Content-Type': 'application/json',
        }),
        body: JSON.stringify(body),
        signal: roundController.signal,
      });
      onActivity?.();

      if (res.status !== 400 || attempt === 2) {
        break;
      }
      const errBody = await res.text().catch(() => '');
      if (body.stream_options && /stream_options/i.test(errBody)) {
        delete body.stream_options;
        continue;
      }
      if (body.tools && /\btools?\b|tool_choice|function.?call/i.test(errBody)) {
        delete body.tools;
        delete body.tool_choice;
        toolsUnsupported = true;
        continue;
      }
      throw new Error(`Local LLM HTTP ${res.status}: ${errBody.slice(0, 240) || res.statusText}`);
    }

    if (!res.ok) {
      const errBody = await res.text().catch(() => '');
      throw new Error(`Local LLM HTTP ${res.status}: ${errBody.slice(0, 240) || res.statusText}`);
    }
    if (!res.body) {
      throw new Error('Local LLM response has no readable body stream');
    }

    let lastCheckedThinkLen = 0;
    let lastCheckedTextLen = 0;

    const mergeToolCallDeltas = (deltas) => {
      if (!Array.isArray(deltas)) return;
      for (const tc of deltas) {
        const idx = Number.isInteger(tc?.index) ? tc.index : 0;
        const existing = toolCallMap.get(idx) || {
          id: '',
          type: 'function',
          function: { name: '', arguments: '' },
        };
        if (tc?.id) existing.id = String(tc.id);
        if (tc?.type) existing.type = String(tc.type);
        if (tc?.function?.name) {
          existing.function.name += String(tc.function.name);
        }
        if (tc?.function?.arguments) {
          existing.function.arguments += String(tc.function.arguments);
        }
        toolCallMap.set(idx, existing);
      }
    };

    const handleSseLine = (rawLine) => {
      const line = rawLine.trim();
      if (!line || !line.startsWith('data:')) return;
      const data = line.slice(5).trim();
      if (!data || data === '[DONE]') return;

      onActivity?.();

      let chunk;
      try {
        chunk = JSON.parse(data);
      } catch {
        return;
      }

      if (chunk?.model) {
        actualModel = String(chunk.model);
      }

      if (chunk?.usage && typeof chunk.usage === 'object') {
        const inputTokens = Math.max(0, Number(chunk.usage.prompt_tokens ?? chunk.usage.input_tokens ?? 0));
        const outputTokens = Math.max(0, Number(chunk.usage.completion_tokens ?? chunk.usage.output_tokens ?? 0));
        const cacheReadTokens = Math.max(
          0,
          Number(
            chunk.usage.prompt_tokens_details?.cached_tokens
              ?? chunk.usage.cached_tokens
              ?? chunk.usage.cache_read_tokens
              ?? 0
          )
        );
        const totalTokens = Math.max(
          inputTokens + outputTokens,
          Number(chunk.usage.total_tokens ?? 0)
        );
        if (inputTokens > 0 || outputTokens > 0 || totalTokens > 0) {
          roundUsage = {
            inputTokens,
            outputTokens,
            cacheReadTokens,
            totalTokens,
          };
        }
      }

      const choice = chunk?.choices?.[0];
      if (!choice) return;

      if (typeof choice.finish_reason === 'string' && choice.finish_reason) {
        finishReason = choice.finish_reason;
      }

      const delta = choice.delta || {};
      const reasoningDelta =
        delta.reasoning_content ?? delta.reasoning ?? choice.reasoning_content ?? '';
      const contentDelta = delta.content ?? '';

      if (reasoningDelta) {
        partialThinking += String(reasoningDelta);
      }
      if (contentDelta) {
        partialText += String(contentDelta);
      }
      if (delta.tool_calls) {
        mergeToolCallDeltas(delta.tool_calls);
      }

      if (reasoningDelta || contentDelta) {
        const { displayThinking, displayText } = splitInlineThinkTags(partialText, partialThinking);
        onChunkProgress?.({
          text: displayText,
          thinking: displayThinking,
          model: actualModel,
        });

        if (displayThinking.length - lastCheckedThinkLen >= 160) {
          lastCheckedThinkLen = displayThinking.length;
          if (detectStreamingRepetition(displayThinking, { isThinking: true }).detected) {
            repetitionAborted = true;
            finishReason = 'repetition_loop';
          }
        }
        if (!repetitionAborted && displayText.length - lastCheckedTextLen >= 160) {
          lastCheckedTextLen = displayText.length;
          if (detectStreamingRepetition(displayText, { isThinking: false }).detected) {
            repetitionAborted = true;
            finishReason = 'repetition_loop';
          }
        }
      }
    };

    reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';

    while (!repetitionAborted) {
      const { done, value } = await reader.read();
      if (done) break;
      onActivity?.();
      buffer += decoder.decode(value, { stream: true });
      let newlineIdx;
      while ((newlineIdx = buffer.indexOf('\n')) !== -1) {
        const line = buffer.slice(0, newlineIdx);
        buffer = buffer.slice(newlineIdx + 1);
        handleSseLine(line);
        if (repetitionAborted) break;
      }
      if (repetitionAborted) break;
    }

    if (repetitionAborted) {
      roundController.abort(new Error('Streaming repetition loop detected'));
      await reader.cancel().catch(() => {});
    } else if (buffer.trim()) {
      handleSseLine(buffer);
      if (repetitionAborted) {
        roundController.abort(new Error('Streaming repetition loop detected'));
        await reader.cancel().catch(() => {});
      }
    }
  } catch (err) {
    if (repetitionAborted) {
      // Cleanly stopped by repetition fuse; fall through to return partial output
    } else {
      throw err;
    }
  } finally {
    signal?.removeEventListener('abort', onParentAbort);
  }

  const { displayThinking: finalThinking, displayText: finalText } = splitInlineThinkTags(
    partialText,
    partialThinking
  );
  const toolCalls = [...toolCallMap.entries()]
    .sort((a, b) => a[0] - b[0])
    .map(([, tc]) => tc)
    .filter((tc) => Boolean(tc?.function?.name));

  return {
    text: finalText,
    thinking: finalThinking,
    rawContent: partialText,
    toolCalls,
    model: actualModel,
    usage: roundUsage,
    finishReason,
    abortedReason: repetitionAborted ? 'repetition_loop' : null,
    toolsUnsupported,
  };
}

const MAX_SAFE_TIMEOUT_MS = 2_147_400_000;

function parseLocalDurationMs(raw, fallback, { allowZero = false, min = 1 } = {}) {
  if (raw === undefined || raw === null || String(raw).trim() === '') {
    return fallback;
  }
  const parsed = Number(raw);
  if (!Number.isFinite(parsed) || parsed < 0) {
    return fallback;
  }
  if (parsed === 0) {
    return allowZero ? 0 : fallback;
  }
  return Math.min(MAX_SAFE_TIMEOUT_MS, Math.max(min, parsed));
}

export async function runLocalTurn({
  bot,
  systemPrompt = '',
  history = [],
  userPrompt,
  config = null,
  onProgress,
  onPermissionRequest = null,
  cwd = process.cwd(),
  enableTools = true,
  routerMode = false,
  signal,
  timeoutMs = 900000,
  idleTimeoutMs = 90000,
  maxToolRounds = 6,
}) {
  const resolvedConfig = resolveLocalConfig(config);
  const effectiveTimeoutMs = parseLocalDurationMs(timeoutMs, 900000, { allowZero: true, min: 1 });
  const rawIdleMs = parseLocalDurationMs(idleTimeoutMs, 90000, { allowZero: false, min: 100 });
  const effectiveIdleMs = effectiveTimeoutMs > 0 ? Math.min(effectiveTimeoutMs, rawIdleMs) : rawIdleMs;
  const controller = new AbortController();
  let timedOut = false;
  let timeoutReasonMsg = '';

  const onExternalAbort = () => {
    controller.abort(signal?.reason || makeAbortError());
  };

  if (signal) {
    if (signal.aborted) {
      throw signal.reason || makeAbortError();
    }
    signal.addEventListener('abort', onExternalAbort, { once: true });
  }

  let timeoutHandle = null;
  if (effectiveTimeoutMs > 0) {
    timeoutHandle = setTimeout(() => {
      if (timedOut || controller.signal.aborted) return;
      timedOut = true;
      timeoutReasonMsg = `Local LLM request timed out after ${effectiveTimeoutMs}ms`;
      controller.abort(makeTimeoutError(effectiveTimeoutMs));
    }, effectiveTimeoutMs);
    timeoutHandle.unref?.();
  }

  let idleHandle = null;
  const pauseIdleWatchdog = () => {
    if (idleHandle) {
      clearTimeout(idleHandle);
      idleHandle = null;
    }
  };
  const resetIdleWatchdog = () => {
    pauseIdleWatchdog();
    idleHandle = setTimeout(() => {
      if (timedOut || controller.signal.aborted) return;
      timedOut = true;
      timeoutReasonMsg = `Local LLM request stalled after ${effectiveIdleMs}ms without output`;
      const err = new Error(timeoutReasonMsg);
      err.name = 'TimeoutError';
      controller.abort(err);
    }, effectiveIdleMs);
    idleHandle.unref?.();
  };
  resetIdleWatchdog();

  const combinedSignal = controller.signal;

  try {
    const requestedModel = await resolveLocalModel(bot?.model, resolvedConfig, combinedSignal);
    const capabilityKey = `${resolvedConfig.baseUrl}::${requestedModel}`;
    const sandbox = bot?.sandbox === undefined ? true : Boolean(bot.sandbox);
    const webSearchAvailable = isLocalWebSearchAvailable();
    const allowMutations = !sandbox && typeof onPermissionRequest === 'function';
    const toolsAllowed = enableTools && !routerMode && !modelsWithoutTools.has(capabilityKey);
    const availableTools = toolsAllowed
      ? getLocalToolDefinitions({ sandbox, webSearchAvailable, allowMutations })
      : [];
    const todayYYYYMMDD = new Date().toISOString().slice(0, 10);
    const toolNamesList = availableTools.map((t) => t.function.name).join(', ');
    const toolHint = availableTools.length > 0
      ? `Current local date: ${todayYYYYMMDD}. Tools available (${toolNamesList}). Use tools only when needed, skip them for casual chat, and do not repeat identical failing tool calls.`
      : '';

    const effectiveSystemPrompt = toolHint
      ? [String(systemPrompt || '').trim(), toolHint].filter(Boolean).join('\n\n')
      : systemPrompt;

    const messages = [];
    if (effectiveSystemPrompt) {
      messages.push({ role: 'system', content: effectiveSystemPrompt });
    }
    messages.push(...normalizeHistory(history));
    messages.push({ role: 'user', content: String(userPrompt || '') });

    let effectiveMaxToolRounds = availableTools.length > 0
      ? Math.max(1, Math.min(8, Number(maxToolRounds) || 6))
      : 0;
    const allSteps = [];
    const allToolCalls = [];
    const allThinkingParts = [];
    const seenToolCalls = new Map();
    let consecutiveDupRounds = 0;
    let toolsDisabledRuntime = false;
    let completedToolCount = 0;
    let actualModel = requestedModel;
    let latestUsage = null;
    let lastFinishReason = null;
    let lastAbortedReason = null;

    const runWebSearchFn = webSearchAvailable ? runPythonWebScript : null;

    const makeChunkProgressHandler = (stepNum) => ({ text, thinking, model }) => {
      actualModel = model || actualModel;
      const combinedThinking = [...allThinkingParts, thinking].filter(Boolean).join('\n\n');
      const liveSteps = [
        ...allSteps,
        ...(thinking || text
          ? [{ stepIndex: stepNum, thinking, toolCalls: [], hasContent: Boolean(text) }]
          : []),
      ];
      onProgress?.({
        status: 'streaming',
        partialText: text,
        thinking: combinedThinking,
        steps: liveSteps,
        toolCalls: allToolCalls,
        completedToolCount,
        model: actualModel,
      });
    };

    for (let round = 0; round <= effectiveMaxToolRounds; round += 1) {
      const hasToolsThisRound =
        !toolsDisabledRuntime &&
        availableTools.length > 0 &&
        round < effectiveMaxToolRounds &&
        consecutiveDupRounds < 2;

      if (!hasToolsThisRound && allToolCalls.length > 0 && (round === effectiveMaxToolRounds || consecutiveDupRounds >= 2)) {
        messages.push({
          role: 'user',
          content:
            consecutiveDupRounds >= 2
              ? 'Repeated identical tool calls were blocked. Stop calling tools and summarize your final answer based on the results already retrieved.'
              : 'Tool limit reached. Stop calling tools and immediately summarize your final answer based on the results already retrieved.',
        });
      }

      const roundTools = hasToolsThisRound ? availableTools : null;
      resetIdleWatchdog();
      const roundRes = await streamOneLocalRound({
        config: resolvedConfig,
        model: requestedModel,
        messages,
        tools: roundTools,
        signal: combinedSignal,
        onActivity: resetIdleWatchdog,
        onChunkProgress: makeChunkProgressHandler(round + 1),
      });

      actualModel = roundRes.model || actualModel;
      if (roundRes.toolsUnsupported) {
        toolsDisabledRuntime = true;
        effectiveMaxToolRounds = 0;
        markModelWithoutTools(capabilityKey);
      }
      if (roundRes.usage) {
        latestUsage = roundRes.usage;
      }
      if (roundRes.thinking) {
        allThinkingParts.push(roundRes.thinking);
      }
      lastFinishReason = roundRes.finishReason || lastFinishReason;
      lastAbortedReason = roundRes.abortedReason || lastAbortedReason;

      // Immediate stop on repetition loop or length truncation with no content and no tool calls
      if (
        roundRes.finishReason === 'repetition_loop' ||
        roundRes.abortedReason === 'repetition_loop' ||
        (roundRes.finishReason === 'length' && !roundRes.text && roundRes.toolCalls.length === 0)
      ) {
        if (roundRes.thinking || roundRes.text) {
          allSteps.push({
            stepIndex: round + 1,
            thinking: roundRes.thinking,
            toolCalls: [],
            hasContent: Boolean(roundRes.text),
          });
        }
        return {
          text: String(roundRes.text || '').trim(),
          thinking: allThinkingParts.join('\n\n'),
          steps: allSteps,
          toolCalls: allToolCalls,
          completedToolCount,
          model: actualModel,
          usage: latestUsage,
          finishReason: roundRes.finishReason || null,
          abortedReason: roundRes.abortedReason || null,
        };
      }

      if (!hasToolsThisRound || roundRes.toolCalls.length === 0) {
        if (roundRes.thinking || roundRes.text) {
          allSteps.push({
            stepIndex: round + 1,
            thinking: roundRes.thinking,
            toolCalls: [],
            hasContent: Boolean(roundRes.text),
          });
        }

        let finalText = String(roundRes.text || '').trim();
        if (!finalText && allToolCalls.length > 0) {
          messages.push({
            role: 'user',
            content:
              'Do not return an empty reply and do not call additional tools. Summarize the retrieved tool results clearly now.',
          });
          resetIdleWatchdog();
          const retryRes = await streamOneLocalRound({
            config: resolvedConfig,
            model: requestedModel,
            messages,
            tools: null,
            signal: combinedSignal,
            onActivity: resetIdleWatchdog,
            onChunkProgress: makeChunkProgressHandler(round + 2),
          });
          actualModel = retryRes.model || actualModel;
          if (retryRes.usage) {
            latestUsage = retryRes.usage;
          }
          if (retryRes.thinking) {
            allThinkingParts.push(retryRes.thinking);
          }
          lastFinishReason = retryRes.finishReason || lastFinishReason;
          lastAbortedReason = retryRes.abortedReason || lastAbortedReason;
          if (retryRes.thinking || retryRes.text) {
            allSteps.push({
              stepIndex: round + 2,
              thinking: retryRes.thinking,
              toolCalls: [],
              hasContent: Boolean(retryRes.text),
            });
          }
          finalText = String(retryRes.text || '').trim();
          if (
            !finalText &&
            lastFinishReason !== 'length' &&
            lastFinishReason !== 'repetition_loop' &&
            lastAbortedReason !== 'repetition_loop'
          ) {
            const summaries = allToolCalls.map((t) => t.summary || t.name).join(', ');
            finalText = `Completed ${completedToolCount} tool calls (${summaries}), but the model returned no summary. Ask to summarize or retry.`;
          }
        }

        return {
          text: finalText,
          thinking: allThinkingParts.join('\n\n'),
          steps: allSteps,
          toolCalls: allToolCalls,
          completedToolCount,
          model: actualModel,
          usage: latestUsage,
          finishReason: lastFinishReason,
          abortedReason: lastAbortedReason,
        };
      }

      const callsToRun = roundRes.toolCalls.slice(0, 4);
      const normalizedCalls = callsToRun.map((tc, idx) => {
        const name = String(tc?.function?.name || 'read_file').trim();
        const rawArgs = typeof tc?.function?.arguments === 'string' ? tc.function.arguments : '{}';
        let parsedArgs = {};
        try {
          parsedArgs = rawArgs.trim() ? JSON.parse(rawArgs) : {};
        } catch {
          parsedArgs = {};
        }
        const callKey = canonicalizeToolCallKey(name, rawArgs);
        const prevCount = seenToolCalls.get(callKey) || 0;
        seenToolCalls.set(callKey, prevCount + 1);
        const duplicateBlocked = prevCount >= 2;
        return {
          id: tc?.id ? String(tc.id) : `call_${round}_${idx}`,
          type: 'function',
          function: {
            name,
            arguments: rawArgs,
          },
          _parsedArgs: parsedArgs,
          _summary: formatLocalToolSummary(name, parsedArgs),
          _duplicateBlocked: duplicateBlocked,
        };
      });

      const allBlocked = normalizedCalls.length > 0 && normalizedCalls.every((c) => c._duplicateBlocked);
      if (allBlocked) {
        consecutiveDupRounds += 1;
      } else {
        consecutiveDupRounds = 0;
      }

      messages.push({
        role: 'assistant',
        content: roundRes.rawContent || '',
        tool_calls: normalizedCalls.map((c) => ({
          id: c.id,
          type: 'function',
          function: c.function,
        })),
      });

      const stepToolItems = normalizedCalls.map((c) => ({
        name: c.function.name,
        args: c._parsedArgs,
        summary: c._summary,
      }));
      allToolCalls.push(...stepToolItems);
      allSteps.push({
        stepIndex: round + 1,
        thinking: roundRes.thinking,
        toolCalls: stepToolItems.map((t) => ({ name: t.name, summary: t.summary })),
        hasContent: false,
      });

      const combinedThinking = allThinkingParts.join('\n\n');
      onProgress?.({
        status: 'tool_use',
        partialText: '',
        thinking: combinedThinking,
        steps: allSteps,
        toolCalls: allToolCalls,
        completedToolCount,
        model: actualModel,
      });

      pauseIdleWatchdog();
      const toolOutputs = await Promise.all(
        normalizedCalls.map(async (call) => {
          let toolOutput;
          if (call._duplicateBlocked) {
            toolOutput = JSON.stringify({
              ok: false,
              duplicate_blocked: true,
              error: 'Duplicate tool call blocked; use previous result or conclude your answer.',
            });
          } else {
            toolOutput = await executeLocalTool({
              name: call.function.name,
              rawArgs: call.function.arguments,
              cwd,
              sandbox,
              signal: combinedSignal,
              onPermissionRequest,
              onBeforeExternalWait: pauseIdleWatchdog,
              onAfterExternalWait: resetIdleWatchdog,
              runWebSearchScript: runWebSearchFn,
            });
          }
          completedToolCount += 1;
          onProgress?.({
            status: 'tool_use',
            partialText: '',
            thinking: combinedThinking,
            steps: allSteps,
            toolCalls: allToolCalls,
            completedToolCount,
            model: actualModel,
          });
          return { call, toolOutput };
        })
      );
      resetIdleWatchdog();

      for (const { call, toolOutput } of toolOutputs) {
        messages.push({
          role: 'tool',
          tool_call_id: call.id,
          name: call.function.name,
          content: toolOutput,
        });
      }

      if (consecutiveDupRounds >= 2) {
        effectiveMaxToolRounds = Math.min(effectiveMaxToolRounds, round + 1);
      }
    }

    return {
      text: '',
      thinking: allThinkingParts.join('\n\n'),
      steps: allSteps,
      toolCalls: allToolCalls,
      completedToolCount,
      model: actualModel,
      usage: latestUsage,
      finishReason: lastFinishReason,
      abortedReason: lastAbortedReason,
    };
  } catch (err) {
    if (timedOut) {
      const timeoutErr = new Error(timeoutReasonMsg || `Local LLM request timed out after ${effectiveTimeoutMs}ms`);
      timeoutErr.name = 'TimeoutError';
      throw timeoutErr;
    }
    if (signal?.aborted) {
      throw signal.reason || makeAbortError();
    }
    throw err;
  } finally {
    if (timeoutHandle) clearTimeout(timeoutHandle);
    if (idleHandle) clearTimeout(idleHandle);
    if (signal) {
      signal.removeEventListener('abort', onExternalAbort);
    }
  }
}
