/**
 * Zero-dependency Scheduled Jobs Engine for Agy Bot (v0.5.0).
 * Implements the 5 production invariants from RFC #15:
 *  1. Isolated short-TTL background ACP pool (45s idle reap) + Local OpenAI-compatible engine support
 *  2. Per-job configurable timeout_ms
 *  3. (job_id, slot_key) SQLite idempotency + single-flight + missed-run policy + frozen config snapshot
 *  4. Structured nothing_to_report noise suppression & Chief escalation
 *  5. Durable SQLite approval gate (waiting_approval) surviving sidecar restarts
 */

import crypto from 'node:crypto';
import { createAcpClient } from './engine-acp.mjs';
import { runLocalTurn, resolveProviderForBot } from './engine-local.mjs';
import { buildSpecialistSystemPrompt, buildChiefSystemPrompt } from './prompts.mjs';
import { computeNextRunIso, formatSlotKey } from './schedule-parser.mjs';

const NOTHING_TO_REPORT_RE = /<<<JOB:NOTHING_TO_REPORT(?:\s+([\s\S]*?))?>>>/i;
const REQUEST_APPROVAL_RE = /<<<JOB:REQUEST_APPROVAL\s*([\s\S]*?)>>>/i;
const MISSED_GRACE_MS = 120_000;

function nowHHMM(date = new Date()) {
  const hh = String(date.getHours()).padStart(2, '0');
  const mm = String(date.getMinutes()).padStart(2, '0');
  return `${hh}:${mm}`;
}

function previewText(text, maxLen = 72) {
  const flat = String(text || '')
    .replace(/\*\*/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (flat.length <= maxLen) return flat;
  return `${flat.slice(0, maxLen - 1)}…`;
}

export function parseScheduledJobDirectives(rawText) {
  const text = String(rawText || '');
  const silentMatch = text.match(NOTHING_TO_REPORT_RE);
  if (silentMatch) {
    return {
      kind: 'nothing_to_report',
      reason: String(silentMatch[1] || '').trim(),
      visibleText: text.replace(NOTHING_TO_REPORT_RE, '').trim(),
    };
  }

  const approvalMatch = text.match(REQUEST_APPROVAL_RE);
  if (approvalMatch) {
    let payload = {};
    const inner = String(approvalMatch[1] || '').trim();
    try {
      payload = JSON.parse(inner);
    } catch {
      payload = { summary: inner.slice(0, 300) };
    }
    const visibleText = text.replace(REQUEST_APPROVAL_RE, '').trim();
    return {
      kind: 'request_approval',
      summary: String(payload.summary || payload.title || visibleText || 'External action requires approval').slice(0, 360),
      followUpPrompt: String(payload.followUpPrompt || payload.actionPrompt || payload.prompt || '').trim(),
      payload,
      visibleText,
    };
  }

  return {
    kind: 'report',
    visibleText: text.trim(),
  };
}

function buildScheduledJobPrompt(snapshot, { isZh }) {
  const lines = [
    isZh
      ? `[定时后台任务：${snapshot.title}]`
      : `[Scheduled Background Job: ${snapshot.title}]`,
    snapshot.prompt,
    '',
    isZh ? '后台执行协议：' : 'Background Execution Protocol:',
  ];

  if (snapshot.notifyPolicy === 'silent_if_nothing_to_report') {
    lines.push(
      isZh
        ? '- 如果本次巡检没有发现需要汇报的变化或异常，请只回复 `<<<JOB:NOTHING_TO_REPORT>>>`（可附简短原因），系统将静默记录到台账而不打扰用户。'
        : '- If there is no actionable change or finding to report, reply ONLY with `<<<JOB:NOTHING_TO_REPORT>>>` (optional brief reason) so it is logged silently without chat noise.'
    );
  }
  lines.push(
    isZh
      ? '- 如果需要执行高风险外部写操作（如对外发帖、发消息、修改外部状态）且尚未获得用户确认，请勿直接执行，而是输出 `<<<JOB:REQUEST_APPROVAL {"summary":"需要确认的操作说明","followUpPrompt":"用户批准后要继续执行的指令"}>>>` 等待人工审批。'
      : '- Before executing any irreversible external side effect (posting publicly, sending external messages, mutating remote state) without prior approval, pause and emit `<<<JOB:REQUEST_APPROVAL {"summary":"What needs approval","followUpPrompt":"Instruction to execute once approved"}>>>`.'
  );
  lines.push(
    isZh
      ? '- 请直接给出精炼、结构化的巡检结果或行动建议。'
      : '- Provide a concise, structured digest of findings and recommended actions.'
  );
  return lines.join('\n');
}

export function createJobScheduler({
  db,
  sseHub,
  getAcpProxyConfig = () => ({ mode: 'auto', customUrl: '' }),
  getModelProviders = () => [],
  getLocalLlmConfig = () => ({}),
  runtimeConfig = null,
  mockEngine = false,
  maxSleepMs = 15 * 60_000,
  autoStart = true,
  acpClientFactory = null,
  localTurnRunner = runLocalTurn,
  nowFn = () => Date.now(),
} = {}) {
  let timer = null;
  let nextWakeupAt = null;
  let started = false;
  let stopped = false;
  let ticking = false;
  let backgroundAcpClient = null;
  const inFlightByJobId = new Map(); // jobId -> { runId, abortController, promise }

  function getLang() {
    const saved = typeof db.getSetting === 'function' ? db.getSetting('ui_lang', 'en') : 'en';
    return saved === 'zh' ? 'zh' : 'en';
  }

  function broadcastJobsChanged(extra = {}) {
    sseHub?.broadcast('jobs_updated', {
      jobs: db.listScheduledJobs(),
      ...extra,
    });
  }

  function broadcastJobRunUpdated(run) {
    if (!run) return;
    sseHub?.broadcast('job_run_updated', { run });
  }

  function broadcastJobApprovalUpdated(approval) {
    sseHub?.broadcast('job_approval_updated', {
      approval: approval || null,
      pendingApprovals: db.listScheduledJobApprovals({ status: 'pending', limit: 50 }),
    });
  }

  function emitThreadMessage(threadId, senderId, text, meta = {}, { incrementUnread = true } = {}) {
    const entity = db.getEntity(threadId);
    if (!entity) return null;
    const time = nowHHMM(new Date(nowFn()));
    const msg = db.addMessage({
      threadId: entity.id,
      role: 'bot',
      senderId,
      type: 'text',
      text,
      meta,
      time,
      updatePreview: false,
      incrementUnread: false,
    });
    const patch = {
      lastTime: time,
      lastPreview: previewText(text),
      lastMessageAt: msg.createdAt || new Date(nowFn()).toISOString(),
    };
    if (incrementUnread) {
      patch.unread = (Number(entity.unread) || 0) + 1;
    }
    db.updateBot(entity.id, patch);
    sseHub?.broadcast('message_added', { threadId: entity.id, message: msg });
    const updatedEntity = db.getEntity(entity.id);
    if (updatedEntity) {
      sseHub?.broadcast('entity_updated', { entity: updatedEntity });
    }
    return msg;
  }

  function getOrCreateBackgroundAcpClient() {
    if (backgroundAcpClient) return backgroundAcpClient;
    const bgRuntimeConfig = {
      ...(runtimeConfig || {}),
      acp: {
        ...(runtimeConfig?.acp || {}),
        maxWarmSessions: 2,
        sessionIdleTtlMs: 45_000,
      },
    };
    if (typeof acpClientFactory === 'function') {
      backgroundAcpClient = acpClientFactory(bgRuntimeConfig);
    } else {
      backgroundAcpClient = createAcpClient({
        getProxyConfig: getAcpProxyConfig,
        runtimeConfig: bgRuntimeConfig,
      });
    }
    return backgroundAcpClient;
  }

  async function executeModelForSnapshot(snapshot, bot, promptText, signal) {
    if (mockEngine) {
      if (promptText.includes('[MOCK_FAIL]')) {
        throw new Error('Mock scheduled job failure');
      }
      if (promptText.includes('[MOCK_NOTHING_TO_REPORT]')) {
        return { text: '<<<JOB:NOTHING_TO_REPORT no changes detected>>>', reasoning: null };
      }
      if (promptText.includes('[MOCK_REQUEST_APPROVAL]')) {
        return {
          text: '<<<JOB:REQUEST_APPROVAL {"summary":"Publish weekly summary draft","followUpPrompt":"Confirm published weekly summary"}>>>',
          reasoning: null,
        };
      }
      return {
        text: `[Scheduled Report: ${snapshot.title}]\nChecked by ${bot.name}: all monitored metrics look healthy.`,
        reasoning: null,
      };
    }

    const isZh = getLang() === 'zh';
    const systemPrompt =
      bot.kind === 'chief' || bot.id === 'chief'
        ? buildChiefSystemPrompt(bot, db.listEntities(), isZh ? 'zh' : 'en')
        : buildSpecialistSystemPrompt(bot, isZh ? 'zh' : 'en');

    const timeoutMs = Number(snapshot.timeoutMs || 600_000);
    if (bot.engine === 'local') {
      const providers = getModelProviders();
      const resolved = resolveProviderForBot(bot, providers, getLocalLlmConfig());
      const result = await localTurnRunner({
        bot,
        systemPrompt,
        messages: [{ role: 'user', content: promptText }],
        config: resolved.config,
        modelId: resolved.modelId,
        signal,
        idleTimeoutMs: Math.min(timeoutMs, 180_000),
      });
      return {
        text: String(result?.text || '').trim(),
        reasoning: result?.reasoning || null,
      };
    }

    const acp = getOrCreateBackgroundAcpClient();
    let capturedApprovalPermission = null;
    // Isolated ephemeral bot copy (no agyConversationId so it NEVER touches interactive chat session!)
    const ephemeralBot = {
      ...bot,
      id: `${bot.id}::bgjob::${Date.now().toString(36)}`,
      agyConversationId: null,
    };
    const result = await acp.runTurn({
      bot: ephemeralBot,
      systemPrompt,
      userPrompt: promptText,
      signal,
      timeouts: {
        maxTurnMs: timeoutMs,
        idleTimeoutMs: Math.min(timeoutMs, 180_000),
        toolIdleTimeoutMs: Math.min(timeoutMs, 300_000),
      },
      onPermissionRequest: async ({ toolCall, options }) => {
        // In unattended background jobs, auto-approve ONLY if user already granted Always-Allow
        const toolTitle = String(toolCall?.title || toolCall?.name || 'External tool action').trim();
        capturedApprovalPermission = {
          summary: toolTitle,
          toolCall,
        };
        return { cancelled: true };
      },
    });

    if (capturedApprovalPermission && !String(result?.text || '').includes('<<<JOB:REQUEST_APPROVAL')) {
      return {
        text: `<<<JOB:REQUEST_APPROVAL ${JSON.stringify({
          summary: capturedApprovalPermission.summary,
          followUpPrompt: `Proceed with the approved scheduled task: ${snapshot.prompt}`,
        })}>>>`,
        reasoning: result?.reasoning || null,
      };
    }

    return {
      text: String(result?.text || '').trim(),
      reasoning: result?.reasoning || null,
    };
  }

  function dispatchJobRun(job, { triggerType = 'schedule', slotKey, customPrompt = null, existingApprovalId = null } = {}) {
    if (!job || stopped) return null;
    if (inFlightByJobId.has(job.id) && !existingApprovalId) {
      return null;
    }

    const bot = db.getEntity(job.botId);
    if (!bot || bot.kind === 'group') {
      return null;
    }

    const effectiveTarget = db.getEntity(job.targetThreadId) ? job.targetThreadId : bot.id;
    const configSnapshot = {
      title: job.title,
      prompt: customPrompt || job.prompt,
      botId: bot.id,
      botName: bot.name,
      engine: bot.engine,
      model: bot.model,
      targetThreadId: effectiveTarget,
      notifyPolicy: job.notifyPolicy,
      escalateToChief: Boolean(job.escalateToChief),
      timeoutMs: job.timeoutMs,
      scheduleKind: job.scheduleKind,
      scheduleExpr: job.scheduleExpr,
    };

    const claim = db.claimScheduledJobRun({
      jobId: job.id,
      botId: bot.id,
      targetThreadId: effectiveTarget,
      triggerType,
      slotKey,
      configSnapshot,
    });
    if (!claim.claimed || !claim.run) {
      return null;
    }

    const runRecord = claim.run;
    const startedMs = nowFn();
    db.updateScheduledJob(job.id, {
      lastRunAt: runRecord.startedAt,
      lastStatus: 'running',
      lastError: '',
    });
    broadcastJobRunUpdated(runRecord);
    broadcastJobsChanged({ reason: 'run_started', jobId: job.id, runId: runRecord.id });

    const abortController = new AbortController();
    let timedOut = false;
    const timeoutHandle = setTimeout(() => {
      timedOut = true;
      abortController.abort();
    }, Number(configSnapshot.timeoutMs || 600_000));
    timeoutHandle.unref?.();

    const runPromise = (async () => {
      const isZh = getLang() === 'zh';
      try {
        const promptText = existingApprovalId
          ? configSnapshot.prompt
          : buildScheduledJobPrompt(configSnapshot, { isZh });
        const result = await executeModelForSnapshot(configSnapshot, bot, promptText, abortController.signal);
        const durationMs = Math.max(0, nowFn() - startedMs);
        const finishedAt = new Date(nowFn()).toISOString();
        const directive = parseScheduledJobDirectives(result?.text || '');

        if (directive.kind === 'nothing_to_report') {
          const updatedRun = db.updateScheduledJobRun(runRecord.id, {
            status: 'succeeded',
            suppressedSilent: true,
            outputPreview: directive.reason || (isZh ? '无新变化（已静默记录）' : 'Nothing to report (silently logged)'),
            durationMs,
            finishedAt,
          });
          db.updateScheduledJob(job.id, {
            lastRunAt: finishedAt,
            lastStatus: 'suppressed_silent',
            lastError: '',
            lastDurationMs: durationMs,
          });
          broadcastJobRunUpdated(updatedRun);
          broadcastJobsChanged({ reason: 'run_silent', jobId: job.id, runId: runRecord.id });
          return updatedRun;
        }

        if (directive.kind === 'request_approval') {
          const approval = db.createScheduledJobApproval({
            jobId: job.id,
            runId: runRecord.id,
            botId: bot.id,
            targetThreadId: effectiveTarget,
            summary: directive.summary,
            payload: {
              ...(directive.payload || {}),
              followUpPrompt: directive.followUpPrompt || '',
              jobTitle: configSnapshot.title,
            },
          });
          const noticeText = isZh
            ? `⏸ **定时任务等待审批 · ${configSnapshot.title}**\n\n${directive.summary}\n\n请在「定时任务」面板中确认批准或拒绝后再执行外部操作。`
            : `⏸ **Scheduled Job Awaiting Approval · ${configSnapshot.title}**\n\n${directive.summary}\n\nApprove or reject this action in Scheduled Jobs before external side effects run.`;
          const noticeMsg = emitThreadMessage(
            effectiveTarget,
            bot.id,
            noticeText,
            {
              scheduledJob: {
                jobId: job.id,
                runId: runRecord.id,
                title: configSnapshot.title,
                triggerType,
                approvalId: approval.id,
                status: 'waiting_approval',
                durationMs,
              },
            },
            { incrementUnread: true }
          );
          const updatedRun = db.updateScheduledJobRun(runRecord.id, {
            status: 'waiting_approval',
            outputPreview: directive.summary,
            outputMessageId: noticeMsg?.id || null,
            durationMs,
            finishedAt,
          });
          db.updateScheduledJob(job.id, {
            lastRunAt: finishedAt,
            lastStatus: 'waiting_approval',
            lastError: '',
            lastDurationMs: durationMs,
          });
          broadcastJobApprovalUpdated(approval);
          broadcastJobRunUpdated(updatedRun);
          broadcastJobsChanged({ reason: 'run_waiting_approval', jobId: job.id, runId: runRecord.id });
          return updatedRun;
        }

        const replyBody =
          directive.visibleText ||
          (isZh ? '定时任务已执行完成（无正文输出）。' : 'Scheduled job completed with empty output.');
        const headerPrefix = isZh
          ? `🕒 **定时任务 · ${configSnapshot.title}**\n\n`
          : `🕒 **Scheduled Job · ${configSnapshot.title}**\n\n`;
        const formattedText = `${headerPrefix}${replyBody}`;
        const outMsg = emitThreadMessage(
          effectiveTarget,
          bot.id,
          formattedText,
          {
            scheduledJob: {
              jobId: job.id,
              runId: runRecord.id,
              title: configSnapshot.title,
              triggerType,
              durationMs,
            },
            ...(result?.reasoning ? { reasoning: result.reasoning } : {}),
          },
          { incrementUnread: true }
        );

        let chiefMsg = null;
        if (configSnapshot.escalateToChief && effectiveTarget !== 'chief' && db.getEntity('chief')) {
          const escalationText = isZh
            ? `📋 **专员定时汇报（${bot.name} · ${configSnapshot.title}）**\n\n${replyBody}`
            : `📋 **Scheduled Digest from ${bot.name} (${configSnapshot.title})**\n\n${replyBody}`;
          chiefMsg = emitThreadMessage(
            'chief',
            bot.id,
            escalationText,
            {
              scheduledJob: {
                jobId: job.id,
                runId: runRecord.id,
                title: configSnapshot.title,
                triggerType,
                escalatedFrom: bot.id,
                durationMs,
              },
            },
            { incrementUnread: true }
          );
        }

        const updatedRun = db.updateScheduledJobRun(runRecord.id, {
          status: 'succeeded',
          outputPreview: previewText(replyBody, 240),
          outputMessageId: outMsg?.id || null,
          chiefMessageId: chiefMsg?.id || null,
          durationMs,
          finishedAt,
        });
        db.updateScheduledJob(job.id, {
          lastRunAt: finishedAt,
          lastStatus: 'succeeded',
          lastError: '',
          lastDurationMs: durationMs,
        });
        broadcastJobRunUpdated(updatedRun);
        broadcastJobsChanged({ reason: 'run_succeeded', jobId: job.id, runId: runRecord.id });
        return updatedRun;
      } catch (err) {
        const durationMs = Math.max(0, nowFn() - startedMs);
        const finishedAt = new Date(nowFn()).toISOString();
        const status = timedOut ? 'timeout' : abortController.signal.aborted ? 'cancelled' : 'failed';
        const errText = timedOut
          ? `Timed out after ${Math.round((configSnapshot.timeoutMs || 600_000) / 1000)}s`
          : String(err?.message || err || 'Scheduled job failed');
        const updatedRun = db.updateScheduledJobRun(runRecord.id, {
          status,
          error: errText,
          durationMs,
          finishedAt,
        });
        db.updateScheduledJob(job.id, {
          lastRunAt: finishedAt,
          lastStatus: status,
          lastError: errText,
          lastDurationMs: durationMs,
        });
        broadcastJobRunUpdated(updatedRun);
        broadcastJobsChanged({ reason: `run_${status}`, jobId: job.id, runId: runRecord.id });
        return updatedRun;
      } finally {
        clearTimeout(timeoutHandle);
        if (inFlightByJobId.get(job.id)?.runId === runRecord.id) {
          inFlightByJobId.delete(job.id);
        }
      }
    })();

    inFlightByJobId.set(job.id, { runId: runRecord.id, abortController, promise: runPromise });
    return { run: runRecord, promise: runPromise };
  }

  function tick() {
    if (stopped || ticking) return [];
    ticking = true;
    const triggered = [];
    try {
      const nowMs = nowFn();
      const nowDate = new Date(nowMs);
      const jobs = db.listScheduledJobs();
      for (const job of jobs) {
        if (!job.enabled) continue;
        if (!job.nextRunAt) {
          const nextIso = computeNextRunIso(job.scheduleKind, job.scheduleExpr, nowDate);
          if (nextIso) db.updateScheduledJob(job.id, { nextRunAt: nextIso });
          continue;
        }
        const dueMs = new Date(job.nextRunAt).getTime();
        if (!Number.isFinite(dueMs) || dueMs > nowMs) continue;

        const nextIso = computeNextRunIso(job.scheduleKind, job.scheduleExpr, nowDate);
        const overdueMs = nowMs - dueMs;

        if (overdueMs > MISSED_GRACE_MS) {
          db.updateScheduledJob(job.id, { nextRunAt: nextIso });
          if (job.missedPolicy === 'coalesce_one') {
            const dispatched = dispatchJobRun(job, {
              triggerType: 'coalesced',
              slotKey: `coalesced_${formatSlotKey(nowDate)}`,
            });
            if (dispatched) triggered.push(dispatched);
          } else {
            broadcastJobsChanged({ reason: 'missed_skipped', jobId: job.id });
          }
          continue;
        }

        db.updateScheduledJob(job.id, { nextRunAt: nextIso });
        const dispatched = dispatchJobRun(job, {
          triggerType: 'schedule',
          slotKey: formatSlotKey(new Date(dueMs)),
        });
        if (dispatched) triggered.push(dispatched);
      }
    } catch (err) {
      console.warn('[agy-bot/scheduler] tick error:', err?.message || err);
    } finally {
      ticking = false;
      if (started && !stopped) {
        scheduleNextWakeup();
      }
    }
    return triggered;
  }

  function triggerJobNow(jobId) {
    const job = db.getScheduledJob(jobId);
    if (!job) return { ok: false, notFound: true };
    if (inFlightByJobId.has(job.id)) {
      return { ok: false, alreadyRunning: true, runId: inFlightByJobId.get(job.id)?.runId || null };
    }
    const slotKey = `manual_${Date.now().toString(36)}_${crypto.randomBytes(3).toString('hex')}`;
    const dispatched = dispatchJobRun(job, { triggerType: 'manual', slotKey });
    if (!dispatched) {
      return { ok: false, error: 'Unable to dispatch scheduled job (owner bot missing or busy)' };
    }
    return { ok: true, run: dispatched.run, promise: dispatched.promise };
  }

  function resolveApproval(approvalId, decision) {
    const existing = db.getScheduledJobApproval(approvalId);
    if (!existing) return { ok: false, notFound: true };
    if (existing.status !== 'pending') {
      return { ok: true, approval: existing, alreadyResolved: true };
    }
    const cleanDecision = decision === 'approve' || decision === 'approved' ? 'approved' : 'rejected';
    const resolved = db.resolveScheduledJobApproval(existing.id, { status: cleanDecision });
    broadcastJobApprovalUpdated(resolved);

    let followUpRun = null;
    if (cleanDecision === 'rejected') {
      const updatedRun = db.updateScheduledJobRun(existing.runId, {
        status: 'cancelled',
        error: 'Rejected by user',
        finishedAt: new Date(nowFn()).toISOString(),
      });
      db.updateScheduledJob(existing.jobId, { lastStatus: 'cancelled', lastError: 'Rejected by user' });
      broadcastJobRunUpdated(updatedRun);
      broadcastJobsChanged({ reason: 'approval_rejected', jobId: existing.jobId });
    } else {
      const job = db.getScheduledJob(existing.jobId);
      const followUpPrompt = String(existing.payload?.followUpPrompt || '').trim();
      if (job && followUpPrompt) {
        const dispatched = dispatchJobRun(job, {
          triggerType: 'manual',
          slotKey: `approved_${existing.id}`,
          customPrompt: followUpPrompt,
          existingApprovalId: existing.id,
        });
        followUpRun = dispatched?.run || null;
      } else {
        const updatedRun = db.updateScheduledJobRun(existing.runId, {
          status: 'succeeded',
          finishedAt: new Date(nowFn()).toISOString(),
        });
        db.updateScheduledJob(existing.jobId, { lastStatus: 'succeeded', lastError: '' });
        broadcastJobRunUpdated(updatedRun);
        broadcastJobsChanged({ reason: 'approval_approved', jobId: existing.jobId });
      }
    }

    return { ok: true, approval: resolved, followUpRun };
  }

  function backfillImportedRoutines() {
    let createdCount = 0;
    try {
      for (const entity of db.listEntities()) {
        if (entity && entity.kind !== 'group' && Array.isArray(entity.pausedRoutines) && entity.pausedRoutines.length > 0) {
          const res = db.syncPausedRoutinesToJobs(entity);
          createdCount += res.created.length;
        }
      }
    } catch (err) {
      console.warn('[agy-bot/scheduler] backfillImportedRoutines failed:', err?.message || err);
    }
    return createdCount;
  }

  function clearWakeupTimer() {
    if (timer) {
      clearTimeout(timer);
      timer = null;
    }
    nextWakeupAt = null;
  }

  /**
   * Event-driven next-fire single-timer scheduler (zero idle wakeups when no jobs are enabled).
   * Caps each sleep window at `maxSleepMs` (default 15m) so macOS sleep/wall-clock jumps recover cleanly.
   */
  function scheduleNextWakeup() {
    clearWakeupTimer();
    if (stopped || !started) return null;

    const nowMs = nowFn();
    const nowDate = new Date(nowMs);
    let earliestDueMs = Infinity;
    let enabledCount = 0;

    try {
      const jobs = db.listScheduledJobs();
      for (const job of jobs) {
        if (!job.enabled) continue;
        enabledCount += 1;
        let dueIso = job.nextRunAt;
        if (!dueIso) {
          dueIso = computeNextRunIso(job.scheduleKind, job.scheduleExpr, nowDate);
          if (dueIso) db.updateScheduledJob(job.id, { nextRunAt: dueIso });
        }
        const dueMs = dueIso ? new Date(dueIso).getTime() : NaN;
        if (Number.isFinite(dueMs) && dueMs < earliestDueMs) {
          earliestDueMs = dueMs;
        }
      }
    } catch (err) {
      console.warn('[agy-bot/scheduler] scheduleNextWakeup error:', err?.message || err);
      return null;
    }

    if (enabledCount === 0 || !Number.isFinite(earliestDueMs)) {
      return null;
    }

    const capMs = Math.max(1_000, Number(maxSleepMs) || 15 * 60_000);
    const rawDelay = earliestDueMs - nowMs;
    const delayMs = rawDelay <= 0 ? 50 : Math.min(rawDelay, capMs);
    nextWakeupAt = new Date(nowMs + delayMs).toISOString();

    timer = setTimeout(() => {
      timer = null;
      nextWakeupAt = null;
      tick();
    }, delayMs);
    timer.unref?.();
    return nextWakeupAt;
  }

  function reschedule() {
    if (!started || stopped) return null;
    return scheduleNextWakeup();
  }

  function getSchedulerState() {
    let enabledJobsCount = 0;
    try {
      enabledJobsCount = db.listScheduledJobs().filter((j) => j.enabled).length;
    } catch {
      // ignore if db closed
    }
    return {
      started,
      armed: Boolean(timer),
      nextWakeupAt,
      enabledJobsCount,
    };
  }

  function start() {
    if (stopped || started) return;
    started = true;
    db.reconcileStaleScheduledJobRuns();
    backfillImportedRoutines();
    scheduleNextWakeup();
  }

  async function shutdown() {
    stopped = true;
    started = false;
    clearWakeupTimer();
    const pending = [];
    for (const entry of inFlightByJobId.values()) {
      entry.abortController.abort();
      pending.push(entry.promise);
    }
    if (pending.length > 0) {
      await Promise.race([
        Promise.allSettled(pending),
        new Promise((resolve) => setTimeout(resolve, 1000).unref?.()),
      ]);
    }
    if (backgroundAcpClient) {
      try {
        await backgroundAcpClient.close();
      } catch {
        // Ignore close error
      }
      backgroundAcpClient = null;
    }
  }

  if (autoStart) {
    start();
  }

  return {
    start,
    tick,
    reschedule,
    getSchedulerState,
    triggerJobNow,
    resolveApproval,
    backfillImportedRoutines,
    getInFlightJobIds: () => Array.from(inFlightByJobId.keys()),
    shutdown,
  };
}
