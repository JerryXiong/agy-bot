import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import {
  computeNextRunDate,
  formatSlotKey,
  parseRoutineSchedule,
  validateAndNormalizeSchedule,
} from '../server/schedule-parser.mjs';
import { createDatabase } from '../server/db.mjs';
import { createJobScheduler, parseScheduledJobDirectives } from '../server/scheduler.mjs';
import { startServer } from '../main.mjs';

async function withTempDir(fn) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'agy-bot-jobs-test-'));
  try {
    return await fn(dir);
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
}

async function waitFor(predicate, timeoutMs = 4000, stepMs = 25) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    const val = await predicate();
    if (val) return val;
    await new Promise((r) => setTimeout(r, stepMs));
  }
  throw new Error('Timed out waiting for condition');
}

test('schedule-parser.mjs validates cron/daily/weekly/interval and parses Grok Bot natural-language routines', () => {
  assert.deepEqual(validateAndNormalizeSchedule('daily', '9:05'), {
    scheduleKind: 'daily',
    scheduleExpr: '09:05',
  });
  assert.deepEqual(validateAndNormalizeSchedule('weekly', 'mon,wed,fri 08:30'), {
    scheduleKind: 'weekly',
    scheduleExpr: '1,3,5 08:30',
  });
  assert.deepEqual(validateAndNormalizeSchedule('interval', '30min'), {
    scheduleKind: 'interval',
    scheduleExpr: '30m',
  });
  assert.deepEqual(validateAndNormalizeSchedule('cron', '0 9 * * 1-5'), {
    scheduleKind: 'cron',
    scheduleExpr: '0 9 * * 1-5',
  });
  assert.throws(() => validateAndNormalizeSchedule('cron', '0 9 * *'), /5 fields/);
  assert.throws(() => validateAndNormalizeSchedule('interval', '0m'), /positive/);

  // Grok Bot / OpenMausBot routine schedules
  const zhDaily = parseRoutineSchedule('每天早上8点半');
  assert.equal(zhDaily.parsed, true);
  assert.equal(zhDaily.scheduleKind, 'daily');
  assert.equal(zhDaily.scheduleExpr, '08:30');

  const enDaily = parseRoutineSchedule('Daily at 9:15 PM');
  assert.equal(enDaily.parsed, true);
  assert.equal(enDaily.scheduleKind, 'daily');
  assert.equal(enDaily.scheduleExpr, '21:15');

  const weekdays = parseRoutineSchedule('工作日 09:00');
  assert.equal(weekdays.parsed, true);
  assert.equal(weekdays.scheduleKind, 'cron');
  assert.equal(weekdays.scheduleExpr, '0 9 * * 1-5');

  const zhWeekly = parseRoutineSchedule('每周一、三、五 10:00');
  assert.equal(zhWeekly.parsed, true);
  assert.equal(zhWeekly.scheduleKind, 'weekly');
  assert.equal(zhWeekly.scheduleExpr, '1,3,5 10:00');

  const interval = parseRoutineSchedule('每2小时');
  assert.equal(interval.parsed, true);
  assert.equal(interval.scheduleKind, 'interval');
  assert.equal(interval.scheduleExpr, '2h');

  const fallback = parseRoutineSchedule('Whenever US equities open');
  assert.equal(fallback.parsed, false);
  assert.equal(fallback.scheduleKind, 'daily');
  assert.equal(fallback.originalSchedule, 'Whenever US equities open');

  // Next run computation
  const base = new Date(2026, 11, 26, 8, 55, 0, 0);
  const nextDaily = computeNextRunDate('daily', '09:00', base);
  assert.equal(formatSlotKey(nextDaily), '2026-12-26T09:00');
  const nextInterval = computeNextRunDate('interval', '30m', base);
  assert.equal(formatSlotKey(nextInterval), '2026-12-26T09:25');
});

test('scheduler.mjs enforces idempotency, silence suppression, Chief escalation, missed policy & durable approvals', async () => {
  await withTempDir(async (dir) => {
    const db = createDatabase(dir);
    try {
      const specialist = db.createBot({
        id: 'bot_market',
        name: 'Market Analyst',
        role: 'Tracks daily market news',
        pausedRoutines: [
          { title: 'Morning Market Brief', schedule: '工作日 08:30', description: 'Summarize overnight macro moves.' },
        ],
      });

      // 1. Auto-backfill pausedRoutines into paused scheduled_jobs (idempotent)
      const events = [];
      const fakeSse = { broadcast: (type, data) => events.push({ type, data }) };
      let fakeNow = new Date(2026, 11, 26, 9, 0, 0, 0).getTime();

      const scheduler = createJobScheduler({
        db,
        sseHub: fakeSse,
        mockEngine: true,
        autoStart: false,
        nowFn: () => fakeNow,
      });

      const backfilled = scheduler.backfillImportedRoutines();
      assert.equal(backfilled, 1);
      assert.equal(scheduler.backfillImportedRoutines(), 0); // idempotent!

      const importedJobs = db.listScheduledJobs({ botId: specialist.id });
      assert.equal(importedJobs.length, 1);
      assert.equal(importedJobs[0].enabled, false);
      assert.equal(importedJobs[0].source, 'grok_import');
      assert.equal(importedJobs[0].scheduleKind, 'cron');
      assert.equal(importedJobs[0].scheduleExpr, '30 8 * * 1-5');

      // 2. Actionable run + Chief escalation + frozen configSnapshot
      const chiefBefore = db.getMessages('chief').length;
      const specBefore = db.getMessages(specialist.id).length;
      const escalJob = db.createScheduledJob({
        botId: specialist.id,
        title: 'Escalating Monitor',
        prompt: 'Check key indices',
        scheduleKind: 'daily',
        scheduleExpr: '09:00',
        escalateToChief: true,
        enabled: true,
        nextRunAt: new Date(fakeNow - 10_000).toISOString(),
      });
      const fired = scheduler.tick();
      assert.equal(fired.length, 1);
      await fired[0].promise;

      assert.equal(db.getMessages(specialist.id).length, specBefore + 1);
      assert.equal(db.getMessages('chief').length, chiefBefore + 1);
      const runs = db.listScheduledJobRuns({ jobId: escalJob.id });
      assert.equal(runs[0].status, 'succeeded');
      assert.equal(runs[0].configSnapshot.title, 'Escalating Monitor');

      // 3. Slot-key idempotency prevents duplicate claim for same (job_id, slot_key)
      const dupClaim = db.claimScheduledJobRun({
        jobId: escalJob.id,
        botId: specialist.id,
        targetThreadId: specialist.id,
        triggerType: 'schedule',
        slotKey: runs[0].slotKey,
      });
      assert.equal(dupClaim.claimed, false);
      assert.equal(dupClaim.duplicate, true);

      // 4. Silent suppression (nothing_to_report) logs to ledger without posting chat noise
      const silentJob = db.createScheduledJob({
        botId: specialist.id,
        title: 'Silent Watcher',
        prompt: 'Check status [MOCK_NOTHING_TO_REPORT]',
        scheduleKind: 'interval',
        scheduleExpr: '30m',
        notifyPolicy: 'silent_if_nothing_to_report',
        enabled: true,
      });
      const specCountBeforeSilent = db.getMessages(specialist.id).length;
      const manualSilent = scheduler.triggerJobNow(silentJob.id);
      assert.equal(manualSilent.ok, true);
      await manualSilent.promise;
      assert.equal(db.getMessages(specialist.id).length, specCountBeforeSilent);
      const silentRuns = db.listScheduledJobRuns({ jobId: silentJob.id });
      assert.equal(silentRuns[0].status, 'succeeded');
      assert.equal(silentRuns[0].suppressedSilent, true);
      assert.equal(db.getScheduledJob(silentJob.id).lastStatus, 'suppressed_silent');

      // 5. Durable approval gate (waiting_approval survives restart & executes on approve)
      const approvalJob = db.createScheduledJob({
        botId: specialist.id,
        title: 'Publisher Job',
        prompt: 'Draft and post [MOCK_REQUEST_APPROVAL]',
        scheduleKind: 'daily',
        scheduleExpr: '10:00',
        enabled: true,
      });
      const manualAppr = scheduler.triggerJobNow(approvalJob.id);
      await manualAppr.promise;
      const pendingApprovals = db.listScheduledJobApprovals({ status: 'pending' });
      assert.equal(pendingApprovals.length, 1);
      assert.equal(db.getScheduledJob(approvalJob.id).lastStatus, 'waiting_approval');

      // Reconcile stale runs must NOT clobber waiting_approval
      assert.equal(db.reconcileStaleScheduledJobRuns(), 0);
      assert.equal(db.listScheduledJobApprovals({ status: 'pending' }).length, 1);

      const resolved = scheduler.resolveApproval(pendingApprovals[0].id, 'approve');
      assert.equal(resolved.ok, true);
      assert.equal(resolved.approval.status, 'approved');
      assert.ok(resolved.followUpRun);
      await waitFor(() => db.getScheduledJob(approvalJob.id).lastStatus === 'succeeded');

      // 6. Missed-run policy: skip vs coalesce_one
      const skipJob = db.createScheduledJob({
        botId: specialist.id,
        title: 'Skip Overdue',
        prompt: 'Skip test',
        scheduleKind: 'interval',
        scheduleExpr: '30m',
        missedPolicy: 'skip',
        enabled: true,
        nextRunAt: new Date(fakeNow - 3_600_000).toISOString(),
      });
      const coalesceJob = db.createScheduledJob({
        botId: specialist.id,
        title: 'Coalesce Overdue',
        prompt: 'Coalesce test',
        scheduleKind: 'interval',
        scheduleExpr: '30m',
        missedPolicy: 'coalesce_one',
        enabled: true,
        nextRunAt: new Date(fakeNow - 3_600_000).toISOString(),
      });
      const overdueFired = scheduler.tick();
      assert.equal(overdueFired.length, 1);
      assert.equal(overdueFired[0].run.jobId, coalesceJob.id);
      assert.equal(overdueFired[0].run.triggerType, 'coalesced');
      await overdueFired[0].promise;
      assert.equal(db.listScheduledJobRuns({ jobId: skipJob.id }).length, 0);
      assert.ok(new Date(db.getScheduledJob(skipJob.id).nextRunAt).getTime() > fakeNow);

      await scheduler.shutdown();
    } finally {
      db.close();
    }
  });
});

test('HTTP API /api/jobs + /api/import/grok/commit auto-creates paused Grok jobs & executes Run Now', async () => {
  await withTempDir(async (dir) => {
    const srv = await startServer({
      port: 0,
      standalonePort: 0,
      dataDir: dir,
      mockEngine: true,
      enableScheduler: true,
      jobMaxSleepMs: 60_000,
    });

    try {
      const base = srv.url.replace(/\/$/, '');

      // 1. Grok Bot import with routines auto-creates paused scheduled jobs
      const importRes = await fetch(`${base}/api/import/grok/commit`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          items: [
            {
              name: 'Grok Scout',
              role: 'Daily AI news scout',
              instructions: 'Track AI releases',
              pausedRoutines: [
                {
                  title: 'AI Morning Digest',
                  schedule: '每天 09:00',
                  description: 'Compile top AI breakthroughs overnight.',
                },
              ],
            },
          ],
        }),
      });
      assert.equal(importRes.status, 200);
      const importData = await importRes.json();
      assert.equal(importData.created.length, 1);
      assert.equal(importData.importedJobs.length, 1);
      const grokJob = importData.importedJobs[0];
      assert.equal(grokJob.enabled, false);
      assert.equal(grokJob.source, 'grok_import');
      assert.equal(grokJob.scheduleKind, 'daily');
      assert.equal(grokJob.scheduleExpr, '09:00');

      // 2. Bootstrap exposes scheduledJobs & scheduledJobApprovals
      const bootRes = await fetch(`${base}/api/bootstrap`);
      assert.equal(bootRes.status, 200);
      const boot = await bootRes.json();
      assert.ok(Array.isArray(boot.scheduledJobs));
      assert.equal(boot.scheduledJobs.length, 1);

      // 3. PATCH enables the Grok-imported job
      const patchRes = await fetch(`${base}/api/jobs/${encodeURIComponent(grokJob.id)}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ enabled: true, escalateToChief: true }),
      });
      assert.equal(patchRes.status, 200);
      const patched = await patchRes.json();
      assert.equal(patched.job.enabled, true);
      assert.ok(patched.job.nextRunAt);

      // 4. POST /api/jobs/:id/run executes manual Run Now
      const runNowRes = await fetch(`${base}/api/jobs/${encodeURIComponent(grokJob.id)}/run`, {
        method: 'POST',
      });
      assert.equal(runNowRes.status, 202);
      const runNowData = await runNowRes.json();
      assert.equal(runNowData.ok, true);

      const completedRun = await waitFor(async () => {
        const r = await fetch(`${base}/api/jobs/${encodeURIComponent(grokJob.id)}/runs`);
        const json = await r.json();
        return json.runs.find((item) => item.id === runNowData.run.id && item.status === 'succeeded');
      });
      assert.equal(completedRun.status, 'succeeded');

      // 5. POST /api/jobs creates a manual job & DELETE removes it
      const createRes = await fetch(`${base}/api/jobs`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          botId: 'chief',
          title: 'Weekly Review',
          prompt: 'Summarize weekly priorities',
          scheduleKind: 'weekly',
          scheduleExpr: '1 10:00',
        }),
      });
      assert.equal(createRes.status, 201);
      const createdJob = (await createRes.json()).job;
      assert.equal(createdJob.botId, 'chief');

      const delRes = await fetch(`${base}/api/jobs/${encodeURIComponent(createdJob.id)}`, {
        method: 'DELETE',
      });
      assert.equal(delRes.status, 200);

      // Directive parser smoke check
      assert.equal(parseScheduledJobDirectives('<<<JOB:NOTHING_TO_REPORT quiet>>>').kind, 'nothing_to_report');
      assert.equal(
        parseScheduledJobDirectives('<<<JOB:REQUEST_APPROVAL {"summary":"Post tweet"}>>>').kind,
        'request_approval'
      );

      // 6. Event-driven single timer: disarms completely (0 wakeups) when no jobs are enabled
      await fetch(`${base}/api/jobs/${encodeURIComponent(grokJob.id)}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ enabled: false }),
      });
      assert.equal(srv.jobScheduler.getSchedulerState().armed, false);
      assert.equal(srv.jobScheduler.getSchedulerState().enabledJobsCount, 0);

      await fetch(`${base}/api/jobs/${encodeURIComponent(grokJob.id)}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ enabled: true }),
      });
      assert.equal(srv.jobScheduler.getSchedulerState().armed, true);
      assert.equal(srv.jobScheduler.getSchedulerState().enabledJobsCount, 1);
      assert.ok(srv.jobScheduler.getSchedulerState().nextWakeupAt);

      // Deleting the bot owning the only enabled job disarms the wakeup timer immediately
      const delBotRes = await fetch(`${base}/api/bots/${encodeURIComponent(grokJob.botId)}`, {
        method: 'DELETE',
      });
      assert.equal(delBotRes.status, 200);
      assert.equal(srv.jobScheduler.getSchedulerState().armed, false);
      assert.equal(srv.jobScheduler.getSchedulerState().enabledJobsCount, 0);
    } finally {
      await srv.close();
    }
  });
});
